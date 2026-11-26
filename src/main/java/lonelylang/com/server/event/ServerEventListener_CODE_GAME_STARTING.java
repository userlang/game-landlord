package lonelylang.com.server.event;

import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.entity.Poker;
import lonelylang.com.poker.entity.Room;
import lonelylang.com.poker.enums.ClientEventCode;
import lonelylang.com.poker.enums.ClientStatus;
import lonelylang.com.poker.enums.RoomStatus;
import lonelylang.com.poker.helper.PokerHelper;
import lonelylang.com.server.ServerContext;
import lonelylang.com.server.common.ChannelUtils;
import lonelylang.com.server.common.JsonUtils;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;

//游戏开始监听器
public class ServerEventListener_CODE_GAME_STARTING implements ServerEventListener{

    @Override
    public void call(ClientSide client, String data) {

        //获取客户房间

         Room room = ServerContext.getRoomId(client.getRoomId());

         //获取房间中的客户端
         LinkedList<ClientSide> clientSideList = room.getClientSideList();

         //获取扑克并发牌

         List<List<Poker>> lists = PokerHelper.distributePoker();

         int i=0;
         //给三个客户端发牌
         for (ClientSide clientSide: room.getClientSideList()){
            clientSide.setPokers(lists.get(i));
            i++;
           }
         List<Poker> dipai = lists.get(3);//底牌
        room.setLandlordPokers(dipai);


        //随机选择一个客户端 叫开始地主玩家 并更新房间状态和相关信息
        int startGrabIndex = (int) (Math.random() * 3);
        ClientSide yudizhu = room.getClientSideList().get(startGrabIndex);
        room.setCurrentSellClient(yudizhu.getId());

        //设置房间的状态是游戏开始 并设置 创建时间和刷新时间
        room.setRoomStatus(RoomStatus.STARTING);
        room.setCreateTime(System.currentTimeMillis());
        room.setLastFlushTime(System.currentTimeMillis());
        //记录第一个有资格叫地主的玩家
        room.setFirstSellClient(yudizhu.getId());

        //声明一个其他扑克牌的集合
        List<List<Poker>> otherPoker=new ArrayList<>();
        //遍历房间中的每一个客户端

        for(ClientSide clientSide: room.getClientSideList()){
            clientSide.setType(2);//2农民
            clientSide.setStatus(ClientStatus.PLAYING);//开始打牌
            if(client.getRole()==1){//玩家
                //把牌推送给客户端
                  String s = JsonUtils.toJson(clientSide.getPokers());


                ChannelUtils.pushToClient(clientSide.getChannel(), ClientEventCode.CODE_SHOW_POKERS,s);
            }


        }

        //开局全员昵称公告：叫分事件只带「叫分者 + 下家」两个昵称，
        //房主的昵称此前从不下行（ROOM_JOIN 只广播加入者），导致叫分阶段
        //左右座位长时间显示「等待中/玩家 #id」。这里一次性把三人
        //clientId→nickname 全量发给每个玩家。
        List<Map<String,Object>> members=new ArrayList<>();
        for(ClientSide c: room.getClientSideList()){
            Map<String,Object> m=new HashMap<>();
            m.put("clientId", c.getId());
            m.put("nickname", c.getNickname());
            members.add(m);
        }
        String memberJson=JsonUtils.toJson(members);
        for(ClientSide clientSide: room.getClientSideList()){
            if(clientSide.getRole()==1){
                ChannelUtils.pushToClient(clientSide.getChannel(), ClientEventCode.CODE_ROOM_MEMBERS, memberJson);
            }
        }

        //广播随机选出的首个叫分者：不带 preClientId 表示「叫分开始」公告，
        //否则客户端不知道谁先叫，随机机制等于不存在（只能靠手动点「轮到我」）。
        Map<String,Object> open=new HashMap<>();
        open.put("roomId", room.getId());
        open.put("nextClientId", yudizhu.getId());
        open.put("nextClientNickname", yudizhu.getNickname());
        String openResult=open.toString();
        for(ClientSide clientSide: room.getClientSideList()){
            if(clientSide.getRole()==1){
                ChannelUtils.pushToClient(clientSide.getChannel(), ClientEventCode.CODE_GAME_LANDLORD_ELECT, openResult);
            }
        }





















    }
}
