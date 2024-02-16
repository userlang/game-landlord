package server.event;

import poker.entity.ClientSide;
import poker.entity.Room;
import server.ServerContext;
import server.common.JsonUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

//出牌重定向
public class ServerEventListener_CODE_GAME_POKER_PLAY_REDIRECT implements ServerEventListener{


    @Override
    public void call(ClientSide client, String data) {

         Room room = ServerContext.getRoomId(client.getRoomId());
         Map<String,Object> datas = JsonUtils.fromJson(data, Map.class);

        List<Map<String,Object>> clients=new ArrayList<>(3);
        for (ClientSide clientSide: room.getClientSideList()) {


        }


    }
}
