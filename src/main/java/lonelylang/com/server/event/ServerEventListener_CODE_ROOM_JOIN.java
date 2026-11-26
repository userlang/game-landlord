package lonelylang.com.server.event;

import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.entity.Room;
import lonelylang.com.poker.enums.ClientEventCode;
import lonelylang.com.poker.enums.ClientStatus;
import lonelylang.com.poker.enums.RoomStatus;
import lonelylang.com.poker.enums.ServerEventCode;
import lonelylang.com.server.ServerContext;
import lonelylang.com.server.common.ChannelUtils;

import java.util.HashMap;
import java.util.LinkedList;
import java.util.Map;
import java.util.concurrent.ConcurrentSkipListMap;

//加入房间
public class ServerEventListener_CODE_ROOM_JOIN implements ServerEventListener{
    @Override
    public void call(ClientSide client, String data) {

         int roomId = Integer.parseInt(data);
         Room roomInfo = ServerContext.getRoomId(roomId);

         if(null==roomInfo){
             //房间不存在
             String result = "{\"roomId\":\""+roomId+"\"}";

             ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_ROOM_JOIN_FAIL_BY_INEXIST,result);
                return;
         }
             if(roomInfo.getClientSideList().size()==3){

                 String result = "{\"roomId\":\""+roomId+"\",\"roomOwner\":\""+roomInfo.getRoomOwner()+"\"}";
                 //房间已经满了。
                 ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_ROOM_PLAY_FAIL_BY_INEXIST1,result);
                return;
             }
             //连接默认准备
             client.setRoomId(roomInfo.getId());
             client.setStatus(ClientStatus.READY);//准备好了

             // 多人几乎同时加入时，各 join 跑在不同 Netty 线程上，
             // 而 clientSideList 是普通 LinkedList（非线程安全）。不加锁会并发
             // 读写导致 LinkedList$ListItr NPE，且 size()==3 判断可能被多个线程
             // 同时命中、重复触发 GAME_STARTING（重复发牌）。按房间对象串行化。
             synchronized (roomInfo) {
             ConcurrentSkipListMap<Integer, ClientSide> clientSideMap = (ConcurrentSkipListMap<Integer, ClientSide>)roomInfo.getClientSideMap();
             clientSideMap.put(client.getId(),client);


             LinkedList<ClientSide> clientSideList = roomInfo.getClientSideList();
             if(clientSideList.size()>0){
                  //获取集合中最后一个元素
                  ClientSide pre = clientSideList.getLast();
                  //然后把当前客户端赋予最后一个元素的下一家
                  pre.setNext(client);
                  //然后把集合中的最后一个元素赋予当前客户端的上一个元素
                  client.setPre(pre);
             }
                clientSideList.add(client);
             //设置房间为等待状态
            roomInfo.setRoomStatus(RoomStatus.WAIT);
            Map<String,Object> reqData=new HashMap<>();
            reqData.put("clientId",client.getId());
            reqData.put("clientNickname",client.getNickname());
            reqData.put("roomId",roomId);
            reqData.put("roomOwner",roomInfo.getRoomOwner());
            reqData.put("roomClientCount",roomInfo.getClientSideList().size());

            //通知其他客户端 告诉他们当前客户端加入房间成功

        for (ClientSide clientSide: roomInfo.getClientSideMap().values()) {
                ChannelUtils.pushToServer(clientSide.getChannel(), ServerEventCode.CODE_ROOM_JOIN,reqData.toString());
        }
        //
        if(clientSideMap.size()==3){//证明房间的人已经够了
             ClientSide first = clientSideList.getFirst();//获取第一个元素 并且让他成为自己的下架
             client.setNext(first);
             clientSideList.getFirst().setPre(client);
             //游戏开始
             ServerEventListener.get(ServerEventCode.CODE_GAME_STARTING).call(client,String.valueOf(roomInfo.getId()));
             return;
        }
             }







    }
}
