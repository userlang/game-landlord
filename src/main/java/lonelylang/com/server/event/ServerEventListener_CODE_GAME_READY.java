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

/**
 * 游戏准备
 */
public class ServerEventListener_CODE_GAME_READY implements ServerEventListener {


    @Override
    public void call(ClientSide client, String data) {
         Room room = ServerContext.getRoomId(client.getRoomId());
        if(room==null){
            return;
        }
        //房间状态
        //玩家状态
        if(room.getRoomStatus()== RoomStatus.STARTING){
            return;
        }
        if(client.getStatus()== ClientStatus.PLAYING||client.getStatus()== ClientStatus.TO_CHOOSE||client.getStatus()== ClientStatus.CALL_LANDLORD){
            return;
        }
        //设置 准备好了 就是没准备  没准备就是准备好了
        client.setStatus(client.getStatus()==ClientStatus.READY?ClientStatus.NO_READY:ClientStatus.READY);

        //组装数据
        Map<String,Object> req=new HashMap<>();

        //验证人数
        Map<Integer, ClientSide> clientSideMap = room.getClientSideMap();
        boolean allReady=true;
        if(clientSideMap.size()<3){
            allReady=false;
        }else {
              LinkedList<ClientSide> clientSideList = room.getClientSideList();
            for (ClientSide clientSide : clientSideList) {
                //如果角色是玩家 并且状态不是准备好了
                if(clientSide.getRole()==1 && clientSide.getStatus()!=ClientStatus.READY){
                        allReady=false; //没有准备好
                        break;
                }
            }
        }
        req.put("\" allReady\"","\" "+allReady+" \"");

        for (ClientSide clientSide:room.getClientSideList()){
            if(clientSide.getRole()==1){//如果等于玩家
                ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_GAME_READY, req.toString());
            }

        }
        //执行游戏开始
        if(allReady){
            ServerEventListener.get(ServerEventCode.CODE_GAME_STARTING).call(client, data);
        }


    }
}
